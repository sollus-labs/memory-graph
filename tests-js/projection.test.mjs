import assert from "node:assert/strict";
import test from "node:test";
import { moveNodeToScreen, panCamera, projectPoint, projectNode, rotatePosition, zoomCamera } from "../web/graph/projection.mjs";

const viewport = { width: 1280, height: 720, readerOpen: false };
const camera = { yaw: 0, pitch: 0, zoom: 1, flatMix: 0, panX: 0, panY: 0 };

test("flat projection uses the independent 2D point and ignores 3D depth", () => {
  const flatCamera = { ...camera, yaw: 0.9, pitch: -0.4, flatMix: 1, panX: 7, panY: -5 };
  const first = projectPoint(10, 20, -120, { x: 40, y: -30 }, flatCamera, viewport);
  const second = projectPoint(10, 20, 240, { x: 40, y: -30 }, flatCamera, viewport);
  assert.deepEqual(first, second);
  assert.equal(first.x, viewport.width * 0.48 + 47);
  assert.equal(first.y, viewport.height / 2 - 35);
  assert.equal(first.depth, 0);
});

test("3D projection responds to yaw, pitch, FOV and zoom", () => {
  const point = { x: 35, y: -20, z: 85 };
  const base = projectPoint(point.x, point.y, point.z, { x: point.x, y: point.y }, camera, viewport);
  const rotated = rotatePosition(point, { ...camera, yaw: 0.6, pitch: 0.25 });
  const turned = projectPoint(point.x, point.y, point.z, { x: point.x, y: point.y }, { ...camera, yaw: 0.6, pitch: 0.25 }, viewport);
  const zoomed = projectPoint(point.x, point.y, point.z, { x: point.x, y: point.y }, { ...camera, zoom: 1.5 }, viewport);
  assert.notEqual(turned.x, base.x);
  assert.notEqual(turned.y, base.y);
  assert.ok(Number.isFinite(rotated.depth));
  assert.ok(Math.abs(zoomed.x - viewport.width * 0.48) > Math.abs(base.x - viewport.width * 0.48));
});

test("zoom keeps the pointer-anchored graph point stationary", () => {
  const cameraState = { ...camera, zoom: 1.2, panX: 18, panY: -11, targetZoom: 1.2, targetPanX: 18, targetPanY: -11 };
  const point = projectPoint(35, -20, 85, { x: 35, y: -20 }, cameraState, viewport);
  zoomCamera(cameraState, -240, point, viewport, 1.2);
  const zoomed = projectPoint(35, -20, 85, { x: 35, y: -20 }, {
    ...cameraState,
    zoom: cameraState.targetZoom,
    panX: cameraState.targetPanX,
    panY: cameraState.targetPanY,
  }, viewport);
  assert.ok(Math.abs(zoomed.x - point.x) < 1e-9);
  assert.ok(Math.abs(zoomed.y - point.y) < 1e-9);
  assert.ok(cameraState.targetZoom > 1.2);
});

test("zoom bounds and reader-shifted graph center stay stable", () => {
  const state = { ...camera, targetZoom: 1, targetPanX: 0, targetPanY: 0 };
  const readerViewport = { ...viewport, readerOpen: true };
  const center = { x: viewport.width * 0.48 - 55, y: viewport.height / 2 };
  zoomCamera(state, -240, center, readerViewport);
  assert.ok(state.targetZoom > 1);
  assert.ok(Math.abs(state.targetPanX) < 1e-9);
  assert.ok(Math.abs(state.targetPanY) < 1e-9);
  zoomCamera(state, -100000, center, readerViewport);
  assert.equal(state.targetZoom, 6);
  zoomCamera(state, 100000, center, readerViewport);
  assert.equal(state.targetZoom, 0.2);
});

test("background pan follows the pointer at any zoom level", () => {
  const pan = { zoom: 4, targetZoom: 4, targetPanX: 10, targetPanY: -5 };
  panCamera(pan, 32, -18);
  assert.equal(pan.targetPanX, 42);
  assert.equal(pan.targetPanY, -23);
});

test("a dragged 3D node projects directly under the pointer", () => {
  const dragCamera = { ...camera, dim: 3, yaw: 0.5, pitch: -0.2, zoom: 1.4, panX: 12, panY: -8, flatMix: 0 };
  const position = { x: 40, y: -18, z: 70 };
  const planar = { x: 20, y: 12 };
  const current = projectPoint(position.x, position.y, position.z, planar, dragCamera, viewport);
  const target = { x: current.x + 75, y: current.y - 32 };
  const moved = moveNodeToScreen(position, planar, target.x, target.y, dragCamera, viewport);
  const projected = projectPoint(moved.position.x, moved.position.y, moved.position.z, moved.flatPosition, dragCamera, viewport);
  assert.ok(Math.abs(projected.x - target.x) < 1e-8);
  assert.ok(Math.abs(projected.y - target.y) < 1e-8);
});

test("a node drag stays under the pointer while transitioning between 3D and 2D", () => {
  const transitionCamera = { ...camera, dim: 2, yaw: 0.45, pitch: 0.2, zoom: 1.3, panX: 9, panY: -6, flatMix: 0.4 };
  const position = { x: 28, y: 16, z: -55 };
  const planar = { x: -24, y: 38 };
  const current = projectPoint(position.x, position.y, position.z, planar, transitionCamera, viewport);
  const target = { x: current.x - 42, y: current.y + 31 };
  const moved = moveNodeToScreen(position, planar, target.x, target.y, transitionCamera, viewport);
  const projected = projectPoint(moved.position.x, moved.position.y, moved.position.z, moved.flatPosition, transitionCamera, viewport);
  assert.ok(Math.abs(projected.x - target.x) < 1e-8);
  assert.ok(Math.abs(projected.y - target.y) < 1e-8);
});

test("projectNode interpolates the 3D projection toward the independent 2D layout", () => {
  const node = { id: "n" };
  const position = { x: 20, y: 10, z: 90 };
  const planar = { x: -40, y: 35 };
  const flat = projectNode(node, position, planar, { ...camera, flatMix: 1 }, viewport);
  assert.equal(flat.x, viewport.width * 0.48 - 40);
  assert.equal(flat.y, viewport.height / 2 + 35);
  assert.equal(flat.depth, 0);
});
