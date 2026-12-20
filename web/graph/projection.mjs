export function createCameraState() {
  return {
    dim: 3,
    flatMix: 0,
    drift: true,
    showBounds: true,
    yaw: 0.42,
    pitch: 0.28,
    zoom: 1,
    panX: 0,
    panY: 0,
    targetYaw: 0.42,
    targetPitch: 0.28,
    targetZoom: 1,
    targetPanX: 0,
    targetPanY: 0,
    dragging: false,
    lastFrameAt: 0,
  };
}

export function orbitCamera(camera, deltaX, deltaY) {
  camera.targetYaw += deltaX * 0.006;
  camera.targetPitch = Math.max(-1.2, Math.min(1.2, camera.targetPitch + deltaY * 0.006));
}

export function panCamera(camera, deltaX, deltaY) {
  camera.targetPanX += deltaX;
  camera.targetPanY += deltaY;
}

export function zoomCamera(camera, deltaY, anchor, viewport, sensitivity = 1) {
  const factor = Math.exp(-deltaY * 0.0015 * sensitivity);
  const nextZoom = Math.max(0.2, Math.min(6, camera.targetZoom * factor));
  if (anchor && viewport) {
    const centerX = viewport.width * 0.48 + (viewport.readerOpen ? -55 : 0);
    const centerY = viewport.height / 2;
    const graphX = (anchor.x - centerX - camera.targetPanX) / camera.targetZoom;
    const graphY = (anchor.y - centerY - camera.targetPanY) / camera.targetZoom;
    camera.targetPanX = anchor.x - centerX - graphX * nextZoom;
    camera.targetPanY = anchor.y - centerY - graphY * nextZoom;
  }
  camera.targetZoom = nextZoom;
}

export function moveNodeToScreen(position, flatPosition, screenX, screenY, camera, viewport) {
  const zoom = Math.max(0.001, camera.zoom);
  const currentPoint = projectPoint(position.x, position.y, position.z, flatPosition, camera, viewport);
  const deltaX = (screenX - currentPoint.x) / zoom;
  const deltaY = (screenY - currentPoint.y) / zoom;
  const nextFlat = { x: flatPosition.x + deltaX, y: flatPosition.y + deltaY };
  const rotated = rotatePosition(position, camera);
  const perspective = 520 / (520 + rotated.depth);
  const rotatedX = rotated.x + deltaX / perspective;
  const rotatedY = rotated.y + deltaY / perspective;
  const depthMix = 1 - camera.flatMix;
  const sinPitch = Math.sin(camera.pitch * depthMix);
  const cosPitch = Math.cos(camera.pitch * depthMix);
  const y1 = rotatedY * cosPitch + rotated.depth * sinPitch;
  const z1 = -rotatedY * sinPitch + rotated.depth * cosPitch;
  const sinYaw = Math.sin(camera.yaw * depthMix);
  const cosYaw = Math.cos(camera.yaw * depthMix);
  const nextPosition = {
    x: rotatedX * cosYaw + z1 * sinYaw,
    y: y1,
    z: depthMix > 0.000001
      ? (-rotatedX * sinYaw + z1 * cosYaw) / depthMix
      : position.z,
  };
  return { position: nextPosition, flatPosition: nextFlat };
}

export function advanceCamera(camera, time) {
  const elapsed = camera.lastFrameAt ? Math.min(40, time - camera.lastFrameAt) : 16.67;
  camera.lastFrameAt = time;
  const ease = 0.11;
  camera.yaw += (camera.targetYaw - camera.yaw) * ease;
  camera.pitch += (camera.targetPitch - camera.pitch) * ease;
  camera.zoom += (camera.targetZoom - camera.zoom) * ease;
  camera.panX += (camera.targetPanX - camera.panX) * ease;
  camera.panY += (camera.targetPanY - camera.panY) * ease;
  camera.flatMix += ((camera.dim === 2 ? 1 : 0) - camera.flatMix) * 0.12;
  if (camera.drift && !camera.dragging && camera.dim === 3) camera.targetYaw += elapsed * 0.00008;
}

export function resetCamera(camera) {
  camera.targetYaw = 0.42;
  camera.targetPitch = 0.28;
  camera.targetZoom = 1;
  camera.targetPanX = 0;
  camera.targetPanY = 0;
  camera.dim = 3;
}

export function focusCameraOnNode(camera, position3d, position2d) {
  if (camera.dim === 2) {
    camera.targetYaw = 0;
    camera.targetPitch = 0;
    camera.targetPanX = -position2d.x;
    camera.targetPanY = -position2d.y;
  } else {
    camera.targetYaw = Math.atan2(-position3d.x, Math.max(40, Math.abs(position3d.z))) * 0.55;
    camera.targetPitch = Math.max(-0.9, Math.min(0.9, -position3d.y / 280));
  }
  camera.targetZoom = 1.28;
}

export function rotatePosition(position, camera) {
  const depthMix = 1 - camera.flatMix;
  const z = position.z * depthMix;
  const yaw = camera.yaw * depthMix;
  const pitch = camera.pitch * depthMix;
  const x1 = position.x * Math.cos(yaw) - z * Math.sin(yaw);
  const z1 = position.x * Math.sin(yaw) + z * Math.cos(yaw);
  return {
    x: x1,
    y: position.y * Math.cos(pitch) - z1 * Math.sin(pitch),
    depth: position.y * Math.sin(pitch) + z1 * Math.cos(pitch),
  };
}

export function projectPoint(x, y, z, flatPosition, camera, viewport) {
  const flat = flatPosition ?? { x, y };
  const rotated = rotatePosition({ x, y, z }, camera);
  const fov = 520;
  const perspective = fov / (fov + rotated.depth);
  const scale3d = perspective * camera.zoom;
  const x3d = rotated.x * scale3d;
  const y3d = rotated.y * scale3d;
  const x2d = flat.x * camera.zoom;
  const y2d = flat.y * camera.zoom;
  const xProjected = x3d + (x2d - x3d) * camera.flatMix;
  const yProjected = y3d + (y2d - y3d) * camera.flatMix;
  const centerX = viewport.width * 0.48 + (viewport.readerOpen ? -55 : 0);
  return {
    x: centerX + xProjected + camera.panX,
    y: viewport.height / 2 + yProjected + camera.panY,
    depth: rotated.depth * (1 - camera.flatMix),
    scale: scale3d + (camera.zoom - scale3d) * camera.flatMix,
  };
}

export function projectNode(node, position, flatPosition, camera, viewport, driftOffset = 0) {
  if (!position || !flatPosition) return null;
  return projectPoint(position.x, position.y + driftOffset, position.z, flatPosition, camera, viewport);
}
