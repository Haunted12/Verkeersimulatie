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

// Visual yaw only. Pixel routes and stop zones stay put, so vehicleWaiting
// distances do not change. Negative yaw turns the east-west road into
// Parkstraat (down-right on the top-down view) and the south arm into
// Sint Antoniusplein (from the bottom-left). The rails then run up toward
// the canal. West approach is Bolswarderweg / west Parkstraat.
export const SCENE_YAW = -0.56;

export const ZONE_IDS = ['2.1', '3.1', '8.1', '4.1', '6.1', '32.1', '24.1', '21.1'];

export function pxToWorld(px, py, yMeters = 0) {
    const dx = (px - 800) * M_PER_PX;
    const dz = (py - 600) * M_PER_PX;
    const c = Math.cos(SCENE_YAW);
    const s = Math.sin(SCENE_YAW);
    return {
        x: dx * c + dz * s,
        y: yMeters,
        z: -dx * s + dz * c
    };
}
