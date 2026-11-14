// Layout numbers from the original 2D drawing. Pixel space is 1600×1600, y down.
export const WORLD = 1600;
export const laneWidth = 80;
export const horizontalRoadTop = 480;
export const horizontalRoadHeight = laneWidth * 3;
export const horizontalRoadBottom = horizontalRoadTop + horizontalRoadHeight;
export const southArmWidth = laneWidth * 3;
export const southArmLeft = 800 - southArmWidth / 2;
export const southOffset = 120;
export const southArmTop = horizontalRoadBottom + southOffset;
export const bikePathHeight = 32;
export const bikePathTopY = horizontalRoadTop - bikePathHeight;
export const bikePathBottomY = horizontalRoadBottom;
export const westStopLineX = 450;
export const eastStopLineX = 1000;
export const trackX = southArmLeft - laneWidth * 1.2;
export const M_PER_PX = 0.05;

export const ZONE_IDS = ['2.1', '3.1', '8.1', '4.1', '6.1', '32.1', '24.1', '21.1'];

export function pxToWorld(px, py, yMeters = 0) {
    return {
        x: (px - 800) * M_PER_PX,
        y: yMeters,
        z: (py - 800) * M_PER_PX
    };
}
