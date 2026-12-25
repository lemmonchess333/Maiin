/**
 * Puts the map where a film's camera has it, over land that rises. The
 * flight on the screen and the film of a video are each placed by this.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import type { FlightCamera } from "./camera";
import type { Reel } from "./flight";
import { cameraPx, type Pose } from "./framing";
import type { SteadyGround } from "./ground";

export function placeCamera(
  map: MapLibreMap,
  reel: Reel,
  camera: FlightCamera,
  ground: SteadyGround,
  pose: Pose,
  atMs: number
): void {
  const { frame, shots, clock } = reel;
  if (!frame) return;
  const stance = ground.stance(
    map,
    camera.way(shots),
    clock.ms,
    atMs,
    cameraPx(frame.height)
  );
  map.setCenterClampedToGround(!stance);
  const view = reel.viewOf(pose);
  map.jumpTo(
    stance
      ? { ...view, pitch: view.pitch - stance.tilt, elevation: stance.height }
      : view
  );
}
