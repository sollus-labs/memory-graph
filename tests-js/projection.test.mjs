import assert from "node:assert/strict";
import test from "node:test";
import { projectPoint, projectNode, rotatePosition } from "../web/graph/projection.mjs";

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

test("projectNode interpolates the 3D projection toward the independent 2D layout", () => {
  const node = { id: "n" };
  const position = { x: 20, y: 10, z: 90 };
  const planar = { x: -40, y: 35 };
  const flat = projectNode(node, position, planar, { ...camera, flatMix: 1 }, viewport);
  assert.equal(flat.x, viewport.width * 0.48 - 40);
  assert.equal(flat.y, viewport.height / 2 + 35);
  assert.equal(flat.depth, 0);
});
